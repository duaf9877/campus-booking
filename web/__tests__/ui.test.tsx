import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import BookingForm from '../components/BookingForm';
import ResourceCard from '../components/ResourceCard';
test('booking form shows validation message for empty input', () => {
  const onBook = jest.fn();
  render(<BookingForm resources={[]} onBook={onBook} />);
  fireEvent.click(screen.getByText('Book'));
  expect(screen.getByRole('alert')).toHaveTextContent('Choose an event');
  expect(onBook).not.toHaveBeenCalled();
});
test('resource card shows availability', () => {
  render(<ResourceCard r={{ id: '1', title: 'AI Workshop', description: '', venue: 'Lab', seatsLeft: 3, capacity: 30 }} />);
  expect(screen.getByText('3 of 30 seats left')).toBeInTheDocument();
});
