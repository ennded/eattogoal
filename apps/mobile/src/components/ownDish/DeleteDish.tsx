import { Text } from 'react-native';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ApiError } from '../../lib/api';
import { deleteOwnDish, describeOwnDishError } from '../../lib/ownDishService';
import { useAuthStore } from '../../stores/authStore';
import { text } from '../../theme/tokens';
import { Button } from '../Button';
import { Sheet } from '../grocery/Sheet';
import { PlanNotice } from '../plan/PlanNotice';

/** Asks first, then deletes an own dish. Mounted only while open. */
export function DeleteDish({ dish, onDeleted, onClose }: { dish: { id: string; name: string }; onDeleted: () => void; onClose: () => void }) {
  const queryClient = useQueryClient();
  const userId = useAuthStore((s) => s.user?.id);
  const remove = useMutation({
    // Already gone, for example when the answer to the first try was lost: that is what the user wants.
    mutationFn: () =>
      deleteOwnDish(dish.id).catch((err: unknown) => {
        if (err instanceof ApiError && err.code === 'NOT_FOUND') return null;
        throw err;
      }),
    onSuccess: () => {
      for (const key of ['ownDishes', 'dishes']) void queryClient.invalidateQueries({ queryKey: [key, userId] });
      void queryClient.invalidateQueries({ queryKey: ['recipe', userId, dish.id] });
      onDeleted();
    },
  });
  const close = () => {
    if (!remove.isPending) onClose();
  };
  return (
    <Sheet title={`Delete ${dish.name}?`} onClose={close} testID="delete-ask">
      <Text style={text.body}>It goes from My dishes. A plan that already has it stays the same, with its groceries.</Text>
      {remove.isError ? <PlanNotice problem={describeOwnDishError(remove.error, 'delete')} /> : null}
      <Button title={remove.isError ? 'Try again' : 'Delete dish'} onPress={() => remove.mutate()} loading={remove.isPending} testID="delete-confirm" />
      <Button title="Keep it" variant="secondary" onPress={close} disabled={remove.isPending} testID="delete-cancel" />
    </Sheet>
  );
}
